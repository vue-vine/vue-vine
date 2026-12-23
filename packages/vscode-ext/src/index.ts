import type { LabsInfo } from '@volar/vscode'
import { activateAutoInsertion, createLabsInfo, getTsdk } from '@volar/vscode'
import * as lsp from '@volar/vscode/node'
import * as vscode from 'vscode'
import { useVineOutputChannel } from './output-channel'
import { useVineExtensionViewFeatures } from './view-features'

const logFormat = new Intl.DateTimeFormat('zh-CN', {
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
export function getLogTimeLabel(): string {
  // Format: `2025-06-18 10:00:00`
  return logFormat.format(new Date())
}

let client: lsp.BaseLanguageClient

export async function activate(context: vscode.ExtensionContext): Promise<LabsInfo> {
  const envInfo = {
    vscodeVersion: vscode.version,
    extensionVersion: context.extension.packageJSON.version,
    machineId: vscode.env.machineId,
    isTrackDisabled: true,
  }

  const serverModule = vscode.Uri.joinPath(context.extensionUri, 'dist', 'server.js')
  const runOptions: lsp.ForkOptions = {
    execArgv: [] as string[],
    env: { ...envInfo },
  }
  const debugOptions: lsp.ForkOptions = {
    execArgv: ['--nolazy', `--inspect=6019`],
    env: { ...envInfo },
  }
  const serverOptions: lsp.ServerOptions = {
    run: {
      module: serverModule.fsPath,
      transport: lsp.TransportKind.ipc,
      options: runOptions,
    },
    debug: {
      module: serverModule.fsPath,
      transport: lsp.TransportKind.ipc,
      options: debugOptions,
    },
  }
  const initializationOptions = {
    typescript: {
      tsdk: (await getTsdk(context))!.tsdk,
    },
  }
  const clientOptions: lsp.LanguageClientOptions = {
    documentSelector: [
      { language: 'typescript' },
      { language: 'vine' },
    ],
    initializationOptions,
  }
  const outputChannelName = 'Vue Vine Extension'
  client = new lsp.LanguageClient(
    'vine-language-server',
    outputChannelName,
    serverOptions,
    clientOptions,
  )

  const outputChannelRef = useVineOutputChannel(client)
  useVineExtensionViewFeatures(client, outputChannelRef)

  const outputChannel = client.outputChannel
  outputChannel.appendLine(`${getLogTimeLabel()} - Starting Vine Language Server ...`)

  // TS request forwarding
  client.onNotification('tsserver/request', ([seq, command, args]) => {
    vscode.commands.executeCommand<{ body?: unknown } | undefined>(
      'typescript.tsserverRequest',
      command,
      args,
      { isAsync: true, lowPriority: true },
    ).then(
      res => client.sendNotification('tsserver/response', [seq, res?.body]),
      () => client.sendNotification('tsserver/response', [seq, undefined]),
    )
  })

  await client.start()
  outputChannel.appendLine(`${getLogTimeLabel()} - Vine language server started`)

  // Register `.vine` with TypeScript 7 Native Preview / built-in TS extension
  // so TS LSP activates and routes hover/completions/definitions/diagnostics to `.vine` files.
  await registerTsContentMappers(context, outputChannel)

  // support for auto close tag
  activateAutoInsertion(['typescript', 'vine'], client)

  const labsInfo = createLabsInfo()
  labsInfo.addLanguageClient(client)

  outputChannel.appendLine(`${getLogTimeLabel()} - Environment info:\n${[
    `  - vscodeVersion: ${envInfo.vscodeVersion}`,
    `  - extensionVersion: ${envInfo.extensionVersion}`,
    `  - machineId: ${envInfo.machineId}`,
  ].join('\n')}`)

  return labsInfo.extensionExports
}

// This method is called when your extension is deactivated
export const deactivate = (): Thenable<any> | undefined => client?.stop()

async function registerTsContentMappers(
  context: vscode.ExtensionContext,
  outputChannel: vscode.OutputChannel,
): Promise<void> {
  const candidateExtIds = [
    'TypeScriptTeam.native-preview',
    'vscode.typescript-language-features',
  ]
  for (const extId of candidateExtIds) {
    const ext = vscode.extensions.getExtension(extId)
    if (!ext) {
      continue
    }
    try {
      const api = await ext.activate()
      const target = typeof api?.registerContentMappers === 'function'
        ? api
        : typeof api?.getAPI?.(0)?.registerContentMappers === 'function'
          ? api.getAPI(0)
          : undefined
      if (target) {
        const disposable = target.registerContentMappers(
          context.extension.id,
          [{ extensions: ['.vine'] }],
        )
        if (disposable) {
          context.subscriptions.push(disposable)
        }
        outputChannel.appendLine(`${getLogTimeLabel()} - Registered .vine content mapper with ${extId}`)
      }
    }
    catch (err) {
      outputChannel.appendLine(`${getLogTimeLabel()} - Failed to register content mapper with ${extId}: ${String(err)}`)
    }
  }
}
