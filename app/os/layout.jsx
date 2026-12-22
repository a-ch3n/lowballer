import { OsShell } from "./ui";

export const metadata = { title: "Lowballer OS" };

export default function OsLayout({ children }) {
  return <OsShell>{children}</OsShell>;
}
