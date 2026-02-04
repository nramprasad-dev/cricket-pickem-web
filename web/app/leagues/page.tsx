
'use client';
import { useEffect, useState } from 'react';

export default function Leagues() {
  const [data, setData] = useState<any[]>([]);
  const api = process.env.NEXT_PUBLIC_API_URL;

  useEffect(() => {
    // Placeholder – you will add auth and call /v1/leagues
  }, []);

  return (
    <div>
      <h2>My Leagues</h2>
      <p>Connect auth and fetch from {api}/v1/leagues</p>
    </div>
  );
}
