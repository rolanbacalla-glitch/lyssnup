export default function handler(
  _req: unknown,
  res: {
    setHeader: (name: string, value: string) => void;
    status: (code: number) => { json: (body: unknown) => void };
  }
): void {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    status: 'healthy',
    platform: 'vercel',
    timestamp: new Date().toISOString(),
  });
}
