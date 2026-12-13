import type { Metadata } from "next";
import { MsHubAboutShowcase } from "@/components/about/MsHubAboutShowcase";
import { getSessionContext } from "@/lib/auth/session-context";
import { getPlatformProviderProfile } from "@/lib/wave10/queries";

export const metadata: Metadata = {
  title: "من نحن — MS.HUB Digital | MK ERP",
};

export default async function AboutMsHubPage() {
  const [session, provider] = await Promise.all([
    getSessionContext(),
    getPlatformProviderProfile(),
  ]);

  return (
    <MsHubAboutShowcase
      profile={provider}
      isPlatformAdmin={session.isPlatformAdmin}
    />
  );
}
