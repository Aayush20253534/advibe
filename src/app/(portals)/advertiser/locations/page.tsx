import { redirect } from "next/navigation";

// Old advertiser bookmarks should return to the workspace, not the public directory.
export default function Page() {
  redirect("/advertiser");
}
