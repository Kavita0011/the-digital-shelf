/** Lightweight buyer-facing icons for the category taxonomy. No DB column needed. */
const CATEGORY_ICONS: Record<string, string> = {
  "templates-productivity": "🧩",
  "notes-study-guides": "📝",
  "ebooks-guides": "📚",
  "planners-printables": "🗓️",
  "journals-trackers": "📔",
  "business-finance-tools": "📊",
  "ai-tech-tools": "🤖",
  "courses-workshops": "🎓",
  "creative-assets": "🎨",
  "stock-media": "🎬",
  "education-teacher-resources": "✏️",
  "resumes-portfolios": "📄",
  "bundles-starter-kits": "🎁",
};

export function categoryIcon(slug: string | null | undefined): string {
  return (slug && CATEGORY_ICONS[slug]) || "✨";
}
