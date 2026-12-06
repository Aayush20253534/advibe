// Public labels for stable API category identifiers. Existing GENERAL, BILLING and DEVICE remain valid.
export const advertiserSupportCategories = [
  ["GENERAL", "General question"],
  ["BILLING", "Billing, payments or refunds"],
  ["ACCOUNT_ACCESS", "Account or sign-in"],
  ["BUSINESS_VERIFICATION", "Business verification (KYC)"],
  ["CAMPAIGN_SETUP", "Campaign setup or targeting"],
  ["CAMPAIGN_REVIEW", "Campaign approval or review"],
  ["CAMPAIGN_DELIVERY", "Campaign delivery or scheduling"],
  ["CREATIVE_UPLOAD", "Creative uploads or approval"],
  ["DESIGN_STUDIO", "Design Studio or merchandise"],
  ["BMA_REFERRALS", "BMA credits or referrals"],
  ["REPORTING", "Reports or analytics"],
  ["TECHNICAL", "Website bug or technical issue"],
  ["OTHER", "Other issue"],
] as const;

export type AdvertiserSupportCategory = typeof advertiserSupportCategories[number][0];

export function supportCategoryLabel(category: string) {
  const key = category.toUpperCase();
  return advertiserSupportCategories.find(([id]) => id === key)?.[1]
    ?? (key === "DEVICE" ? "Screen problem" : category.replaceAll("_", " "));
}
