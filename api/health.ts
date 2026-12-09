export const config = {
  runtime: 'edge',
};

export default async function handler(): Promise<Response> {
  return Response.json(
    {
      ok: true,
      status: 'healthy',
      platform: 'vercel',
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
