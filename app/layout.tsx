import "@fontsource-variable/inter/index.css";
import "./styles.css";
export const metadata = {
  title: "Tickline · Market intelligence",
  description:
    "Explore global stocks, discover brands and compare market share.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
