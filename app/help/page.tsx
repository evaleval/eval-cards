import { redirect } from "next/navigation"

// Help was merged into the About page. Keep old links working.
export default function HelpPage() {
  redirect("/about#guides")
}
