/** Validate at build/start time. Disabled maps ignore even leftover browser keys. */
export function validateMapsConfig(env) {
  const enabled = env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED ?? "false";
  if (enabled !== "true" && enabled !== "false")
    throw new Error("NEXT_PUBLIC_GOOGLE_MAPS_ENABLED must be true or false");
  if (enabled === "true" && (typeof env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY !== "string" ||
      !env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY.trim() || env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY.length > 256))
    throw new Error("NEXT_PUBLIC_GOOGLE_MAPS_ENABLED=true requires NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY");
  // Interactive outlines use the separately billable Maps JavaScript API.
  // This switch defaults off so existing no-charge Embed maps keep working.
  const coverageEnabled=env.NEXT_PUBLIC_GOOGLE_MAPS_COVERAGE_ENABLED??"false";
  if(coverageEnabled!=="true"&&coverageEnabled!=="false")
    throw new Error("NEXT_PUBLIC_GOOGLE_MAPS_COVERAGE_ENABLED must be true or false");
  if(coverageEnabled==="true"&&enabled!=="true")
    throw new Error("NEXT_PUBLIC_GOOGLE_MAPS_COVERAGE_ENABLED=true requires NEXT_PUBLIC_GOOGLE_MAPS_ENABLED=true");
  if(coverageEnabled==="true"&&(typeof env.NEXT_PUBLIC_GOOGLE_MAPS_JS_KEY!=="string"||
     !env.NEXT_PUBLIC_GOOGLE_MAPS_JS_KEY.trim()||env.NEXT_PUBLIC_GOOGLE_MAPS_JS_KEY.length>256))
    throw new Error("NEXT_PUBLIC_GOOGLE_MAPS_COVERAGE_ENABLED=true requires NEXT_PUBLIC_GOOGLE_MAPS_JS_KEY");
}

/** Published catalogue coordinates only; this does not establish inventory or delivery. */
export function mapsEmbedUrl(key, lat, lng, enabled = "false") {
  if (enabled !== "true" || typeof key !== "string" || !key.trim() || key.length > 256 ||
      !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const url = new URL("https://www.google.com/maps/embed/v1/view");
  url.search = new URLSearchParams({ key: key.trim(), center: `${lat},${lng}`, zoom: "14", maptype: "roadmap" }).toString();
  return url.toString();
}

/** A 10-character Open Location Code for the configured, public area center. */
function areaPlusCode(lat,lng){
  const alphabet="23456789CFGHJMPQRVWX";
  let north=Math.min(1_439_999,Math.floor((lat+90)*8000+1e-8));
  let east=Math.min(2_879_999,Math.floor(((lng===180?-180:lng)+180)*8000+1e-8));
  let key="";
  for(const unit of [160_000,8_000,400,20,1]){
    key+=alphabet[Math.floor(north/unit)]+alphabet[Math.floor(east/unit)];
    north%=unit;
    east%=unit;
  }
  return key.slice(0,8)+"+"+key.slice(8);
}

/** Maps Embed place mode drops a marker; the input is not device GPS. */
export function mapsAreaPinEmbedUrl(key,lat,lng,enabled="false"){
  const view=mapsEmbedUrl(key,lat,lng,enabled);
  if(!view)return null;
  const url=new URL(view);
  url.pathname="/maps/embed/v1/place";
  url.searchParams.set("q",areaPlusCode(lat,lng));
  return url.toString();
}
