export const REWARD_CLAIMS_OPEN_AT = '2027-07-01T00:00:00+06:00';

export function rewardClaimsOpen(now = Date.now()) {
  return now >= Date.parse(REWARD_CLAIMS_OPEN_AT);
}
