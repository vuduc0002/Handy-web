-- Unique partial index giúp chống ghi trùng giao dịch SePAY khi webhook retry đồng thời
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_sepay_ref_unique
  ON public.transactions (payment_method)
  WHERE status = 'SUCCESS' AND payment_method LIKE 'VIETQR:%';
