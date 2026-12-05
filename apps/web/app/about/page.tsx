import { auth } from "@clerk/nextjs/server";
import { LandingPage } from "../../components/landing/landing-page";

export const metadata = {
  title: "GoldenRetriever: save it once, fetch it by asking",
  description: "A personal knowledge base that answers your questions from the pages, PDFs and notes you saved, with citations.",
};

export default async function AboutPage() {
  const { userId } = await auth();
  return <LandingPage signedIn={Boolean(userId)} />;
}
