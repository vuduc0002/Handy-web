export const dynamic = 'force-dynamic';

import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { PLAN_PRICES, MIN_PLAN_PRICE } from '@/lib/plans';
import type { PlanType } from '@/lib/types';

/**
 * So sánh chuỗi an toàn theo thời gian hằng số (chống timing attack)
 */
function safeCompareKey(received: string, expected: string): boolean {
  if (!received || !expected) return false;
  const bufA = Buffer.from(received, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Tính toán ngày hết hạn VIP dựa vào plan_type và thời hạn hiện tại (nếu còn hạn).
 * - Nếu tài khoản hiện đang là gói 'lifetime' (is_premium && !currentVipUntil) → giữ nguyên null (vĩnh viễn).
 * - Nếu gói mới là 'lifetime' → null (vĩnh viễn).
 * - Nếu tài khoản đang còn hạn (currentVipUntil > now) → cộng dồn thêm vào currentVipUntil để không mất ngày cũ.
 */
function computeVipUntil(
  planType: PlanType,
  currentIsPremium?: boolean | null,
  currentVipUntil?: string | null,
  currentPlanType?: string | null
): { vipUntil: string | null; finalPlanType: PlanType } {
  // Bảo vệ gói lifetime hiện có: tuyệt đối không hạ cấp về gói có thời hạn
  if (currentIsPremium && (!currentVipUntil || currentPlanType === 'lifetime')) {
    return { vipUntil: null, finalPlanType: 'lifetime' };
  }

  if (planType === 'lifetime') {
    return { vipUntil: null, finalPlanType: 'lifetime' };
  }

  const now = new Date();
  let baseDate = now;
  if (currentIsPremium && currentVipUntil) {
    const existingExpiry = new Date(currentVipUntil);
    if (!isNaN(existingExpiry.getTime()) && existingExpiry > now) {
      baseDate = existingExpiry;
    }
  }

  const nextExpiry = new Date(baseDate.getTime());
  switch (planType) {
    case '3m':
      nextExpiry.setMonth(nextExpiry.getMonth() + 3);
      return { vipUntil: nextExpiry.toISOString(), finalPlanType: '3m' };
    case '6m':
      nextExpiry.setMonth(nextExpiry.getMonth() + 6);
      return { vipUntil: nextExpiry.toISOString(), finalPlanType: '6m' };
    case '1y':
      nextExpiry.setFullYear(nextExpiry.getFullYear() + 1);
      return { vipUntil: nextExpiry.toISOString(), finalPlanType: '1y' };
  }
}

/**
 * Trích xuất plan_type từ nội dung chuyển khoản.
 * Hỗ trợ các cú pháp:
 * - "HD3M", "HD6M", "HD1Y", "HDLIFETIME" (hoặc HD_3M, HD-3M, HD 3M)
 * - "HANDYVIP 3m", "HANDYVIP 6m", "HANDYVIP 1y", "HANDYVIP lifetime"
 * - Từ khóa độc lập: "3M", "6M", "1Y", "LIFETIME"
 */
function parsePlanFromContent(content: string): PlanType | null {
  const normalized = content.toUpperCase();

  // 1. Tiền tố HD: HD3M, HD6M, HD1Y, HDLIFETIME
  const hdMatch = normalized.match(/HD(?:_|-|\s)?(3M|6M|1Y|LIFETIME)/i);
  if (hdMatch) return hdMatch[1].toLowerCase() as PlanType;

  // 2. Tiền tố HANDY / HANDYVIP
  const handyMatch = normalized.match(/HANDY(?:VIP)?(?:_|-|\s)*(3M|6M|1Y|LIFETIME)/i);
  if (handyMatch) return handyMatch[1].toLowerCase() as PlanType;

  // 3. Từ khóa độc lập
  if (/\b3M\b/.test(normalized)) return '3m';
  if (/\b6M\b/.test(normalized)) return '6m';
  if (/\b1Y\b/.test(normalized)) return '1y';
  if (/LIFETIME/.test(normalized)) return 'lifetime';

  return null;
}

/**
 * Fallback khi người dùng xóa mã gói trong nội dung chuyển khoản:
 * Chỉ suy ra gói tương ứng khi số tiền >= đúng giá niêm yết của gói đó.
 */
function parsePlanFromAmount(amount: number): PlanType | null {
  if (amount >= PLAN_PRICES.lifetime) return 'lifetime';
  if (amount >= PLAN_PRICES['1y']) return '1y';
  if (amount >= PLAN_PRICES['6m']) return '6m';
  if (amount >= PLAN_PRICES['3m']) return '3m';
  return null;
}

/**
 * Trích xuất UUID 36 ký tự chuẩn từ nội dung chuyển khoản.
 */
function extractUserUuid(transferContent: string): string | null {
  // Cách 1: Quét toàn chuỗi tìm UUID chuẩn có dấu gạch ngang (8-4-4-4-12)
  const matchUuid = transferContent.match(
    /([a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12})/i
  );
  if (matchUuid) {
    return matchUuid[1].toLowerCase();
  }

  // Cách 2: Tìm 32 ký tự hex liền kề độc lập (ngân hàng xóa dấu gạch ngang)
  const matchRaw32 = transferContent.match(/\b([a-fA-F0-9]{32})\b/i);
  if (matchRaw32) {
    const raw = matchRaw32[1].toLowerCase();
    return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`;
  }

  // Cách 3: Quét toàn bộ tiền tố (HD..., HANDY..., HD<uuid>) và chọn mốc CUỐI CÙNG mà phía sau vẫn còn đủ >= 32 ký tự hex.
  // Tránh việc chuỗi chứa cả 'HANDYVIP' lẫn 'HD<uuid>' dừng sớm ở 'HANDYVIP' rồi nuốt chữ 'D' của 'HD' vào UUID.
  const prefixRegex =
    /(?:HD(?:_|-|\s)?(?:3M|6M|1Y|LIFETIME)|HD(?=[a-fA-F0-9\s-]{32})|\bHD\b|HANDY(?:VIP)?(?:_|-|\s)*(?:3M|6M|1Y|LIFETIME)?)/gi;
  let candidateRaw32: string | null = null;
  let prefixMatch: RegExpExecArray | null;
  while ((prefixMatch = prefixRegex.exec(transferContent)) !== null) {
    const afterPrefix = transferContent.slice(prefixMatch.index + prefixMatch[0].length);
    const hexCandidate = afterPrefix.replace(/[^a-fA-F0-9]/g, '');
    if (hexCandidate.length >= 32) {
      candidateRaw32 = hexCandidate.slice(0, 32).toLowerCase();
    }
  }
  if (candidateRaw32) {
    return `${candidateRaw32.slice(0, 8)}-${candidateRaw32.slice(8, 12)}-${candidateRaw32.slice(12, 16)}-${candidateRaw32.slice(16, 20)}-${candidateRaw32.slice(20)}`;
  }

  return null;
}

// ============================================================================
// Security: In-memory Rate Limiting cho các request không hợp lệ / brute-force
// ============================================================================
interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitMap = new Map<string, RateLimitEntry>();
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 phút

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
    return { allowed: false, retryAfterSec };
  }

  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function cleanupRateLimitMap() {
  const now = Date.now();
  for (const [ip, entry] of rateLimitMap.entries()) {
    if (now > entry.resetAt) rateLimitMap.delete(ip);
  }
}

export async function POST(req: NextRequest) {
  try {
    // =========================================================================
    // 1. Xác thực Request từ SePAY & Chống Brute-Force Rate Limiting
    // =========================================================================
    const rawAuth =
      req.headers.get('authorization') ||
      req.headers.get('x-sepay-api-key') ||
      '';

    const token = rawAuth.replace(/^(Apikey|Bearer)\s+/i, '').trim();
    const expectedKey = process.env.SEPAY_API_KEY?.trim() || '';

    if (!expectedKey || !safeCompareKey(token, expectedKey)) {
      cleanupRateLimitMap();
      const ip =
        req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        req.headers.get('x-real-ip') ||
        'unknown';

      const { allowed, retryAfterSec } = checkRateLimit(ip);
      if (!allowed) {
        console.warn(`[SePAY Webhook] Rate limit exceeded for unauthorized IP: ${ip}`);
        return Response.json(
          { error: `Too Many Requests. Thử lại sau ${retryAfterSec} giây.` },
          {
            status: 429,
            headers: { 'Retry-After': String(retryAfterSec) },
          }
        );
      }

      console.warn(`[SePAY Webhook] Unauthorized attempt from IP: ${ip}`);
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // =========================================================================
    // 2. Đọc và kiểm tra JSON Payload
    // =========================================================================
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    // Kiểm tra chiều giao dịch: Chỉ xử lý giao dịch tiền vào ('in')
    const transferType =
      typeof body.transferType === 'string' ? body.transferType.toLowerCase().trim() : 'in';
    if (transferType !== 'in') {
      return Response.json(
        { ignored: true, reason: 'Outgoing transfer ignored' },
        { status: 200 }
      );
    }

    // Kiểm tra số tài khoản nhận nếu có cấu hình SEPAY_ACCOUNT_NUMBER
    const expectedAccount = process.env.SEPAY_ACCOUNT_NUMBER?.trim();
    if (
      expectedAccount &&
      typeof body.accountNumber === 'string' &&
      body.accountNumber.trim() !== expectedAccount
    ) {
      console.warn('[SePAY Webhook] Sai tài khoản thụ hưởng:', body.accountNumber);
      return Response.json(
        { error: 'Account number mismatch' },
        { status: 400 }
      );
    }

    const transferContent = String(body.content || body.description || '');
    const amount = Number(body.transferAmount);
    const referenceCode =
      body.referenceCode !== undefined && body.referenceCode !== null
        ? String(body.referenceCode).trim()
        : '';
    const sepayTxId =
      body.id !== undefined && body.id !== null ? String(body.id).trim() : '';

    // Mã định danh duy nhất cho giao dịch SePAY để chống cộng trùng (idempotency)
    const uniqueRefKey = referenceCode || sepayTxId;
    const paymentMethodTag = uniqueRefKey ? `VIETQR:${uniqueRefKey}` : 'VIETQR';

    console.log('[SePAY Webhook] Nhận giao dịch hợp lệ:', {
      referenceCode: uniqueRefKey || null,
      amount,
      content: transferContent,
    });

    // =========================================================================
    // 3. Kiểm tra Idempotency (Chống xử lý trùng khi SePAY retry webhook)
    // =========================================================================
    if (uniqueRefKey) {
      const { data: existingTx, error: existingTxError } = await supabaseAdmin
        .from('transactions')
        .select('id, user_id, status')
        .eq('payment_method', paymentMethodTag)
        .eq('status', 'SUCCESS')
        .limit(1);

      if (existingTxError) {
        console.error('[SePAY Webhook] Lỗi kiểm tra giao dịch trùng lặp:', existingTxError);
        return Response.json(
          { error: `Lỗi cơ sở dữ liệu khi kiểm tra giao dịch: ${existingTxError.message}` },
          { status: 500 }
        );
      }

      if (existingTx && existingTx.length > 0) {
        console.log('[SePAY Webhook] Giao dịch đã được xử lý trước đó, bỏ qua:', paymentMethodTag);
        return Response.json(
          {
            success: true,
            duplicate: true,
            message: 'Giao dịch đã được xử lý trước đó',
            user_id: existingTx[0].user_id,
            referenceCode: uniqueRefKey,
          },
          { status: 200 }
        );
      }
    }

    // =========================================================================
    // 4. Trích xuất mã nhận diện UUID
    // =========================================================================
    const formattedUuid = extractUserUuid(transferContent);

    if (!formattedUuid) {
      console.warn('[SePAY Webhook] Không tìm thấy mã nhận diện hợp lệ trong nội dung:', transferContent);
      return Response.json(
        { error: 'Không tìm thấy mã nhận diện người dùng hợp lệ trong nội dung chuyển khoản' },
        { status: 400 }
      );
    }

    // =========================================================================
    // 5. Xác định gói VIP và đối chiếu chặt chẽ số tiền theo bảng giá niêm yết
    // =========================================================================
    if (isNaN(amount) || amount < MIN_PLAN_PRICE) {
      console.warn(`[SePAY Webhook] Số tiền ${amount} thấp hơn gói tối thiểu ${MIN_PLAN_PRICE}`);
      const { error: failedTxErr } = await supabaseAdmin.from('transactions').insert({
        user_id: formattedUuid,
        amount: isNaN(amount) ? 0 : amount,
        status: 'FAILED',
        payment_method: uniqueRefKey ? `VIETQR_UNDERPAID:${uniqueRefKey}` : 'VIETQR_UNDERPAID',
      });
      if (failedTxErr) {
        console.warn('[SePAY Webhook] Không thể ghi log giao dịch thiếu tiền:', failedTxErr.message);
      }
      return Response.json(
        { error: `Số tiền chuyển khoản (${amount}đ) thấp hơn mức tối thiểu (${MIN_PLAN_PRICE}đ)` },
        { status: 400 }
      );
    }

    const contentPlan = parsePlanFromContent(transferContent);
    const planType: PlanType | null = contentPlan ?? parsePlanFromAmount(amount);

    if (!planType) {
      return Response.json(
        { error: 'Không xác định được gói VIP hợp lệ từ nội dung và số tiền chuyển khoản' },
        { status: 400 }
      );
    }

    const requiredAmount = PLAN_PRICES[planType];
    if (amount < requiredAmount) {
      console.warn(
        `[SePAY Webhook] Chuyển thiếu tiền cho gói ${planType}: nhận ${amount}đ, yêu cầu ${requiredAmount}đ`
      );
      const { error: underpaidErr } = await supabaseAdmin.from('transactions').insert({
        user_id: formattedUuid,
        amount,
        status: 'FAILED',
        payment_method: uniqueRefKey ? `VIETQR_UNDERPAID:${uniqueRefKey}` : 'VIETQR_UNDERPAID',
      });
      if (underpaidErr) {
        console.warn('[SePAY Webhook] Không thể ghi log giao dịch underpaid:', underpaidErr.message);
      }
      return Response.json(
        {
          error: `Số tiền chuyển khoản (${amount}đ) không đủ cho gói ${planType.toUpperCase()} (${requiredAmount}đ)`,
        },
        { status: 400 }
      );
    }

    // =========================================================================
    // 6. Xác thực Profile tồn tại & tính trước thời hạn VIP (chưa nâng cấp VIP ngay)
    // =========================================================================
    const { data: initialProfile, error: fetchProfileError } = await supabaseAdmin
      .from('profiles')
      .select('id, is_premium, vip_until, plan_type')
      .eq('id', formattedUuid)
      .maybeSingle();

    if (fetchProfileError) {
      console.error('[SePAY Webhook] Lỗi tra cứu profile:', fetchProfileError);
      return Response.json(
        { error: `Lỗi cơ sở dữ liệu: ${fetchProfileError.message}` },
        { status: 500 }
      );
    }

    let targetProfile = initialProfile;
    let userId = formattedUuid;

    if (!targetProfile) {
      // Cơ chế dự phòng (Failsafe): Nếu chưa có row trong profiles, kiểm tra auth.users và tạo row mặc định (chưa kích hoạt VIP)
      console.warn('[SePAY Webhook] Profile chưa có trong bảng profiles, kiểm tra auth.users...', formattedUuid);
      try {
        const { data: authUserData, error: authUserError } =
          await supabaseAdmin.auth.admin.getUserById(formattedUuid);
        if (authUserError || !authUserData?.user) {
          console.error('[SePAY Webhook] Không tìm thấy user với UUID:', formattedUuid);
          return Response.json(
            { error: `Không tìm thấy tài khoản người dùng tương ứng với ID ${formattedUuid}` },
            { status: 404 }
          );
        }

        const { error: upsertBaseError } = await supabaseAdmin
          .from('profiles')
          .upsert(
            {
              id: authUserData.user.id,
              email: authUserData.user.email || '',
              role: 'USER',
              is_premium: false,
              vip_until: null,
              plan_type: null,
            },
            { onConflict: 'id', ignoreDuplicates: true }
          );

        if (upsertBaseError) {
          console.error('[SePAY Webhook] Không thể tạo profile cơ sở:', upsertBaseError);
          return Response.json(
            { error: 'Không thể khởi tạo profile cho người dùng' },
            { status: 500 }
          );
        }

        const { data: reloadedProfile, error: reloadError } = await supabaseAdmin
          .from('profiles')
          .select('id, is_premium, vip_until, plan_type')
          .eq('id', authUserData.user.id)
          .single();

        if (reloadError || !reloadedProfile) {
          console.error('[SePAY Webhook] Không thể đọc lại profile sau khi khởi tạo:', reloadError);
          return Response.json(
            { error: 'Không thể đọc thông tin profile người dùng' },
            { status: 500 }
          );
        }

        targetProfile = reloadedProfile;
        userId = reloadedProfile.id;
      } catch (authErr) {
        console.error('[SePAY Webhook] Lỗi tra cứu auth.users:', authErr);
        return Response.json(
          { error: `Không tìm thấy tài khoản người dùng tương ứng với ID ${formattedUuid}` },
          { status: 404 }
        );
      }
    } else {
      userId = targetProfile.id;
    }

    const { vipUntil, finalPlanType } = computeVipUntil(
      planType,
      targetProfile.is_premium,
      targetProfile.vip_until,
      targetProfile.plan_type
    );

    console.log('[SePAY Webhook] Plan xác định:', {
      requestedPlan: planType,
      finalPlanType,
      vipUntil,
    });

    // =========================================================================
    // 7. Claim Transaction First (Ghi transactions trước để chặn race-condition ở DB)
    // =========================================================================
    const { data: insertedTx, error: txInsertError } = await supabaseAdmin
      .from('transactions')
      .insert({
        user_id: userId,
        amount,
        status: 'SUCCESS',
        payment_method: paymentMethodTag,
      })
      .select('id')
      .single();

    if (txInsertError) {
      if (txInsertError.code === '23505') {
        console.log('[SePAY Webhook] Phát hiện request trùng song song (23505), bỏ qua:', paymentMethodTag);
        return Response.json(
          {
            success: true,
            duplicate: true,
            message: 'Giao dịch đã được xử lý trước đó',
            user_id: userId,
            referenceCode: uniqueRefKey || null,
          },
          { status: 200 }
        );
      }

      console.error('[SePAY Webhook] Lỗi ghi nhận bảng transactions:', txInsertError);
      return Response.json(
        { error: `Lỗi cơ sở dữ liệu khi ghi nhận giao dịch: ${txInsertError.message}` },
        { status: 500 }
      );
    }

    // =========================================================================
    // 8. Nâng cấp VIP trong bảng profiles (Rollback transaction nếu lỗi)
    // =========================================================================
    const { data: updatedData, error: updateError } = await supabaseAdmin
      .from('profiles')
      .update({ is_premium: true, vip_until: vipUntil, plan_type: finalPlanType })
      .eq('id', userId)
      .select('id');

    if (updateError || !updatedData || updatedData.length === 0) {
      console.error('[SePAY Webhook] Lỗi cập nhật profile, tiến hành rollback giao dịch:', updateError);
      const { error: rollbackError } = await supabaseAdmin
        .from('transactions')
        .delete()
        .eq('id', insertedTx.id);
      if (rollbackError) {
        console.error('[SePAY Webhook] Rollback transaction thất bại:', rollbackError);
      }
      return Response.json(
        { error: `Lỗi cơ sở dữ liệu khi cập nhật profile: ${updateError?.message || 'Unknown'}` },
        { status: 500 }
      );
    }

    console.log(`[SePAY Webhook] Đã nâng cấp VIP (${finalPlanType}) thành công cho User: ${userId}`);

    return Response.json(
      {
        success: true,
        message: 'Nâng cấp tài khoản VIP thành công',
        user_id: userId,
        plan_type: finalPlanType,
        vip_until: vipUntil,
        referenceCode: uniqueRefKey || null,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error('[SePAY Webhook] Lỗi ngoại lệ hệ thống:', error);
    return Response.json(
      { error: error instanceof Error ? error.message : 'Internal Server Error' },
      { status: 500 }
    );
  }
}

// Endpoint GET để kiểm tra trạng thái hoạt động của Webhook
export async function GET() {
  return Response.json({
    status: 'ok',
    service: 'SePAY Webhook Handler for HANDY',
    timestamp: new Date().toISOString(),
  });
}
