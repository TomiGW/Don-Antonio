import type { FastifyInstance } from 'fastify'

export async function multipartBody(filename: string, content: Buffer, contentType = 'application/octet-stream') {
  const fd = new FormData()
  fd.append('file', new Blob([new Uint8Array(content)], { type: contentType }), filename)
  const res = new Response(fd)
  return { payload: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type')! }
}

export async function uploadDryRun(app: FastifyInstance, headers: Record<string, string>, filename: string, content: Buffer, contentType?: string) {
  const { payload, contentType: ct } = await multipartBody(filename, content, contentType)
  return app.inject({ method: 'POST', url: '/api/v1/imports/products/dry-run', payload, headers: { ...headers, 'content-type': ct } })
}
