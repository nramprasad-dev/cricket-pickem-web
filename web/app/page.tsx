
import Link from 'next/link';
export default function Home() {
  return (
    <div>
      <h1>Welcome to Cricket Pick'em</h1>
      <p><Link href="/leagues">Go to Leagues</Link></p>
    </div>
  )
}
