export function isCustomerBillSmsActive(billDate) {
  const timestamp = new Date(billDate).getTime();
  return Number.isFinite(timestamp) && timestamp >= new Date('2027-01-01T00:00:00+06:00').getTime();
}
