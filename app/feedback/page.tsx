import { redirect } from "next/navigation"

// Feedback was merged into the About page. Keep old links and bookmarks working.
export default function FeedbackRedirectPage() {
  redirect("/about#feedback")
}
