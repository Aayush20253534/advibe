// Government of India: https://knowindia.india.gov.in/states-uts/
export const INDIA_REGIONS=[
 ["AN","Andaman and Nicobar Islands"],["AP","Andhra Pradesh"],["AR","Arunachal Pradesh"],["AS","Assam"],["BH","Bihar"],
 ["CH","Chandigarh"],["CG","Chhattisgarh"],["DH","Dadra and Nagar Haveli and Daman and Diu"],["DL","Delhi"],["GA","Goa"],
 ["GJ","Gujarat"],["HR","Haryana"],["HP","Himachal Pradesh"],["JK","Jammu and Kashmir"],["JH","Jharkhand"],["KA","Karnataka"],
 ["KL","Kerala"],["LA","Ladakh"],["LD","Lakshadweep"],["MP","Madhya Pradesh"],["MH","Maharashtra"],["MN","Manipur"],
 ["ML","Meghalaya"],["MZ","Mizoram"],["NL","Nagaland"],["OD","Odisha"],["PY","Puducherry"],["PB","Punjab"],["RJ","Rajasthan"],
 ["SK","Sikkim"],["TN","Tamil Nadu"],["TS","Telangana"],["TR","Tripura"],["UP","Uttar Pradesh"],["UK","Uttarakhand"],["WB","West Bengal"],
] as const;
const UT_CODES = new Set(["AN","CH","DH","DL","JK","LA","LD","PY"]);
export const INDIA_REGION_GROUPS = [
  ["States", INDIA_REGIONS.filter(([code]) => !UT_CODES.has(code))],
  ["Union territories", INDIA_REGIONS.filter(([code]) => UT_CODES.has(code))],
] as const;

export function indiaRegionCode(value: string): string {
  const key = value.trim().toLowerCase();
  return INDIA_REGIONS.find(([code, name]) => code.toLowerCase() === key || name.toLowerCase() === key)?.[0] ?? "";
}
