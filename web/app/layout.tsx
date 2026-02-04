
export const metadata = { title: "Cricket Pick'em" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui', margin: 0 }}>
        <div style={{ background:'#0038A8', color:'#fff', padding:'10px 16px', fontWeight:700 }}>Cricket Pick'em</div>
        <main style={{ padding: 16 }}>{children}</main>
      </body>
    </html>
  );
}
