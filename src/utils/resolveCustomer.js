import { supabase } from '../supabaseClient';

export async function resolveCustomer({ name, phone, address, customerId }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('আবার লগইন করুন।');
  const response = await fetch('/api/customers/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ name, phone, address, customerId })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'কাস্টমার সেভ করা যায়নি।');
  return data.customer;
}
