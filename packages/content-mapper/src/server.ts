import type {
  CloseProjectParams,
  InitializeParams,
  OpenProjectParams,
  PositionEncoding,
  TransformParams,
} from 'ts-content-mapper'
import type { VineContentMapperOptions, VineContentMapperProjectState } from './mapper'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { createVueVineContentMapper } from './mapper'

interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: number | string | null
  method: string
  params?: any
}

function selectPositionEncoding(offered?: PositionEncoding[]): PositionEncoding {
  if (!offered || offered.length === 0) {
    return 'utf-16'
  }
  if (offered.includes('utf-16')) {
    return 'utf-16'
  }
  if (offered.includes('utf-8')) {
    return 'utf-8'
  }
  throw new Error('The host did not offer a supported position encoding')
}

function writeMessage(message: Record<string, unknown>) {
  const body = Buffer.from(JSON.stringify(message), 'utf8')
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`)
  process.stdout.write(body)
}

function runServer() {
  const mapper = createVueVineContentMapper()
  const projects = new Map<string, {
    project: VineContentMapperProjectState | undefined
    params: OpenProjectParams<VineContentMapperOptions>
  }>()
  let session: { positionEncoding: PositionEncoding, locale?: string } | undefined
  let input: Buffer = Buffer.alloc(0)

  // Ensure accidental logs from dependencies never corrupt stdout JSON-RPC framing
  /* eslint-disable no-console */
  console.log = console.info = console.warn = console.debug = (...args: unknown[]) => {
    console.error(...args)
  }
  /* eslint-enable no-console */

  async function handleMessage(message: JsonRpcRequest) {
    const controller = new AbortController()
    try {
      let result: unknown
      switch (message.method) {
        case 'initialize': {
          const params = (message.params ?? {}) as InitializeParams & { protocolVersion?: number }
          const positionEncoding = selectPositionEncoding(params.positionEncodings)
          session = {
            positionEncoding,
            locale: params.locale,
          }
          result = {
            // Include protocolVersion for TS 7.1 preview / editor builds that still check it;
            // TS 7.1.2+ ignores unknown fields on InitializeResult.
            protocolVersion: typeof params.protocolVersion === 'number' ? params.protocolVersion : 1,
            positionEncoding,
            diagnosticSource: mapper.diagnosticSource,
          }
          break
        }
        case 'openProject': {
          if (!session) {
            throw new Error('The content mapper has not been initialized')
          }
          const params = message.params as OpenProjectParams<VineContentMapperOptions>
          const opened = mapper.openProject
            ? await mapper.openProject(params, {
                positionEncoding: session.positionEncoding,
                locale: session.locale,
                signal: controller.signal,
              })
            : {}
          const { project, ...rest } = opened
          projects.set(params.projectHandle, { project, params })
          result = rest
          break
        }
        case 'transform': {
          if (!session) {
            throw new Error('The content mapper has not been initialized')
          }
          const params = message.params as TransformParams
          const entry = projects.get(params.projectHandle)
          if (!entry) {
            throw new Error(`Unknown project handle ${JSON.stringify(params.projectHandle)}`)
          }
          result = await mapper.transform(params, {
            positionEncoding: session.positionEncoding,
            locale: session.locale,
            signal: controller.signal,
            project: entry.project!,
            openProjectParams: entry.params,
          })
          break
        }
        case 'closeProject': {
          const params = message.params as CloseProjectParams
          projects.delete(params.projectHandle)
          result = null
          break
        }
        default: {
          if (message.id !== undefined) {
            writeMessage({
              jsonrpc: '2.0',
              id: message.id,
              error: {
                code: -32601,
                message: `Unknown method ${message.method}`,
              },
            })
          }
          return
        }
      }

      if (message.id !== undefined) {
        writeMessage({
          jsonrpc: '2.0',
          id: message.id,
          result: result ?? null,
        })
      }
    }
    catch (error) {
      if (message.id !== undefined) {
        writeMessage({
          jsonrpc: '2.0',
          id: message.id,
          error: {
            code: -32603,
            message: error instanceof Error ? error.message : String(error),
          },
        })
      }
    }
  }

  function readMessages() {
    while (true) {
      const headerEnd = input.indexOf('\r\n\r\n')
      if (headerEnd < 0) {
        return
      }
      const header = input.subarray(0, headerEnd).toString('ascii')
      const lengthMatch = /^Content-Length:\s*(\d+)$/im.exec(header)
      if (!lengthMatch?.[1]) {
        console.error('Missing Content-Length header')
        process.exitCode = 1
        return
      }
      const contentLength = Number(lengthMatch[1])
      const messageStart = headerEnd + 4
      const messageEnd = messageStart + contentLength
      if (input.length < messageEnd) {
        return
      }
      const message = JSON.parse(input.subarray(messageStart, messageEnd).toString('utf8')) as JsonRpcRequest
      input = input.subarray(messageEnd)
      void handleMessage(message)
    }
  }

  process.stdin.on('data', (chunk: Buffer | string) => {
    input = Buffer.concat([input, typeof chunk === 'string' ? Buffer.from(chunk) : chunk])
    readMessages()
  })
  process.stdin.on('error', (error) => {
    console.error(error)
    process.exitCode = 1
  })
}

runServer()
