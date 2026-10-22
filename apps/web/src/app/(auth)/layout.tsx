// Log in / sign up pages: full screen, no store header or footer.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main className="flex-1">{children}</main>;
}
