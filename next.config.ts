import type { NextConfig } from "next";
import { validateMapsConfig } from "./src/services/maps-embed.mjs";

validateMapsConfig(process.env);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingIncludes:{
    "/api/design-studio/\\[businessId\\]/\\[product\\]/\\[view\\]":["./assets/advertiser-studio/*/blank.webp","./assets/advertiser-studio/*/example.webp"],
  },
  outputFileTracingExcludes:{
    "/api/design-studio/**":["./assets/advertiser-studio/README.md","./assets/advertiser-studio/*/{alternate,desktop,mobile,thumb,back-example}.webp","./assets/advertiser-studio/*/*.svg"],
  },

  // Existing admin and player bookmarks are canonicalized before the portal layouts render.
  async redirects(){ return [
    {source:"/admin",destination:"/0000BMA0/admin",permanent:false},
    {source:"/admin/:path*",destination:"/0000BMA0/admin/:path*",permanent:false},
    {source:"/driver/phone-player",destination:"/screen",permanent:false},
  ]; },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      // Baseline isolation only; a nonce-based script policy requires separate browser validation.
      { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'" },
    ] }, { source: "/screen", headers: [
      // Only the standalone Screen Portal document can request a foreground location fix.
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "private, no-store" },
    ] }];
  },
};

export default nextConfig;
