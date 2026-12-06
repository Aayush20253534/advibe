import assert from "node:assert/strict";
import test from "node:test";
import {campaignReportPeriod,campaignReportDays,campaignReportCsv} from "../src/modules/telemetry/campaign-report.js";

test("campaign analytics uses IST dates rather than the server's UTC day",()=>{
 const period=campaignReportPeriod({},new Date("2026-12-05T19:00:00Z"));
 assert.equal(period.timeZone,"Asia/Kolkata");
 assert.equal(period.to.toISOString(),"2026-12-06T00:00:00.000Z");
 assert.equal(period.from.toISOString(),"2026-11-23T00:00:00.000Z");
});

test("date range is bounded and rejects invalid, future and repeated parameters",()=>{
 const now=new Date("2026-12-06T10:00:00Z");
 const period=campaignReportPeriod({from:"2026-11-06",to:"2026-12-06"},now);
 assert.equal(campaignReportDays(period.from,period.to,[]).length,31);
 for(const q of [{from:"2026-11-05",to:"2026-12-06"},{from:"2026-02-31"},{to:"2026-12-07"},
  {from:["2026-12-01","2026-12-02"]},{campaignId:"some-other-campaign"}])
  assert.throws(()=>campaignReportPeriod(q,now));
});

test("CSV reports real recorded counts and fills absent dates with zero counts",()=>{
 const {from,to}=campaignReportPeriod({from:"2026-12-04",to:"2026-12-06"},new Date("2026-12-06T09:00:00Z"));
 const days=campaignReportDays(from,to,[{serviceDate:new Date("2026-12-05T00:00:00Z"),count:7}]);
 assert.equal(campaignReportCsv(days),"service_date_ist,qualified_device_playbacks\r\n2026-12-04,0\r\n2026-12-05,7\r\n2026-12-06,0\r\n");
});
