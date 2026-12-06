export const campaignGoals={
 awareness:"Brand awareness",local_visits:"Store or venue visits",promotion:"Promotions, offers & sales",
 product_launch:"Product or service launch",lead_generation:"Lead generation & enquiries",website_traffic:"Website traffic",
 app_installs:"App installs & sign-ups",event_attendance:"Event attendance",brand_recall:"Brand recall & repeated exposure",
 launch_location:"New store or location opening",recruitment:"Hiring & recruitment",community_outreach:"Community outreach",
 fundraising:"Fundraising & donations",customer_retention:"Repeat visits & customer loyalty",
 public_information:"Public information campaign",other:"Other",
} as const;

export const campaignAudiences={
 general:"General audience",commuters:"Daily commuters",local_shoppers:"Local shoppers",business_audience:"Business audience",
 students:"Students",young_professionals:"Young professionals",office_workers:"Office workers",families:"Families & parents",
 senior_adults:"Older adults",tourists:"Tourists & visitors",residents:"Local residents",small_business_owners:"Small business owners",
 commuters_drivers:"Drivers & riders",food_diners:"Food & dining customers",health_fitness:"Health & fitness enthusiasts",
 event_goers:"Event & entertainment audiences",job_seekers:"Job seekers",premium_shoppers:"Premium shoppers",
 digital_consumers:"App and online shoppers",other:"Other",
} as const;

export type CampaignObjective=keyof typeof campaignGoals;
export type CampaignAudience=keyof typeof campaignAudiences;

export const campaignIndustryGroups=[
 ["Retail & consumer",["Retail","E-commerce","Consumer goods (FMCG)","Fashion & apparel","Beauty & personal care","Jewellery & luxury","Consumer electronics","Home & furniture","Grocery & supermarkets","Consumer services"]],
 ["Food, stay & travel",["Food & beverage","Restaurants & cafés","Hotels & hospitality","Travel & tourism","Airlines & aviation","Transport & mobility","Logistics & delivery"]],
 ["Health & learning",["Healthcare & hospitals","Pharmaceuticals","Diagnostics & laboratories","Dental & eye care","Fitness & wellness","Education & schools","Higher education","Coaching & test preparation","EdTech & skills training"]],
 ["Finance, property & professional",["Banking","Insurance","Financial services","FinTech","Real estate","Construction & infrastructure","Architecture & interior design","Professional services","Legal services","Accounting & consulting","Recruitment & staffing"]],
 ["Tech, media & entertainment",["Technology & software","Telecommunications","Advertising & marketing","Media & publishing","Entertainment & cinema","Sports & recreation","Events & exhibitions","Gaming & esports","Arts & culture"]],
 ["Manufacturing & industry",["Automotive","Manufacturing","Industrial & B2B","Agriculture & agribusiness","Energy & utilities","Clean energy & environment","Chemicals & materials","Textiles","Mining & metals","Packaging","Wholesale & distribution"]],
 ["Public & community",["Government & public services","Nonprofits & charities","Associations & community groups","Social enterprises"]],
] as const;

export const customCampaignIndustry="__other_industry";
const campaignIndustryValues:readonly string[]=campaignIndustryGroups.flatMap(([,values])=>[...values]);
export function initialCampaignIndustry(value?:string|null):{option:string;custom:string}{
 const name=value?.trim()??"";
 const match=campaignIndustryValues.find(industry=>industry.toLowerCase()===name.toLowerCase());
 return match?{option:match,custom:""}:name?{option:customCampaignIndustry,custom:name}:{option:"",custom:""};
}
