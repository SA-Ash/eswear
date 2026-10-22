// In development no real email/SMS goes out: tell the tester where codes land.
export default function DevCodeHint({ channel }: { channel: "email" | "sms" | "whatsapp" }) {
  if (process.env.NODE_ENV !== "development") return null;
  return (
    <p className="mt-4 border border-dashed border-line bg-white/50 px-3 py-2 text-[11px] text-ink/70">
      Dev:{" "}
      {channel === "email" ? (
        <>
          emails land in Mailpit at{" "}
          <a href="http://localhost:8025" target="_blank" rel="noreferrer" className="underline">
            localhost:8025
          </a>
        </>
      ) : (
        <>the {channel === "sms" ? "SMS" : "WhatsApp message"} is printed in the worker&apos;s terminal (pnpm dev)</>
      )}
      .
    </p>
  );
}
