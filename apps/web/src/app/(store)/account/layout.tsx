import FlashToast from "@/components/FlashToast";
import AccountGate from "./AccountGate";
import AccountNav from "./AccountNav";

export default function AccountLayout({ children }: LayoutProps<"/account">) {
  return (
    <AccountGate>
      <div className="mx-auto grid max-w-[1440px] gap-12 px-6 pb-24 pt-16 md:grid-cols-[180px_1fr] md:px-14 lg:gap-16">
        <AccountNav />
        <div className="min-w-0">{children}</div>
        <FlashToast />
      </div>
    </AccountGate>
  );
}
