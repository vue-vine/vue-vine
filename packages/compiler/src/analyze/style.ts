import type {
  VineStyleLang,
  VineStyleMeta,
  VineStyleValidArg,
} from '../types'
import type { InternalAnalyzeRunner } from './types'
import hashId from 'hash-sum'
import {
  getNodeLocation,
  getTemplateElementContentRange,
  isIdentifier,
  isStringLiteral,
  isTaggedTemplateExpression,
  isTemplateLiteral,
} from '../ast'
import { SUPPORTED_STYLE_FILE_EXTS } from '../constants'
import { vineErr } from '../diagnostics'
import { parseCssVars } from '../style/analyze-css-vars'

function getVineStyleSource(vineStyleArg: VineStyleValidArg) {
  let styleLang: VineStyleLang = 'css'
  let styleSource = ''
  let range: [number, number] | undefined
  if (isTaggedTemplateExpression(vineStyleArg)) {
    const { tag } = vineStyleArg
    if (isIdentifier(tag)) {
      styleLang = tag.name as VineStyleLang
      const styleSourceNode = vineStyleArg.quasi.quasis[0]
      styleSource = styleSourceNode.value.raw
      range = getTemplateElementContentRange(styleSourceNode)
    }
  }
  else if (isStringLiteral(vineStyleArg)) {
    styleSource = vineStyleArg.value
    range = [vineStyleArg.start, vineStyleArg.end]
  }
  else if (isTemplateLiteral(vineStyleArg)) {
    const styleSourceNode = vineStyleArg.quasis[0]
    styleSource = styleSourceNode.value.raw
    range = getTemplateElementContentRange(styleSourceNode)
  }
  return {
    styleSource,
    styleLang,
    range,
  }
}

export const analyzeVineStyle: InternalAnalyzeRunner = (
  { vineFileCtx, vineCompFnCtx, vineCompilerHooks, compFnCollection },
) => {
  const vineStyleRecords = compFnCollection?.countingMacros.vineStyle ?? []
  // Validation guarantees that `vineStyle` macro calls have a single argument
  // which is a string literal, template literal, or tagged template expression.
  if (!vineStyleRecords.length) {
    return
  }

  for (const { node: vineStyleMacroCall, calleeName: macroCalleeName } of vineStyleRecords) {
    const vineStyleArg = vineStyleMacroCall.arguments[0]
    if (!vineStyleArg) {
      return
    }
    const {
      styleLang,
      styleSource,
      range,
    } = getVineStyleSource(
      vineStyleArg as VineStyleValidArg,
    )
    const isExternalFilePathSource = (
      macroCalleeName === 'vineStyle.import'
      || macroCalleeName === 'vineStyle.import.scoped'
    )
    const scoped = (
      macroCalleeName === 'vineStyle.scoped'
      || macroCalleeName === 'vineStyle.import.scoped'
    )
    const styleMeta: VineStyleMeta = {
      lang: styleLang,
      source: styleSource,
      isExternalFilePathSource,
      range,
      scoped,
      fileCtx: vineFileCtx,
      compCtx: vineCompFnCtx,
    }
    vineCompFnCtx.macrosInfoForVolar.push({
      macroType: 'vineStyle',
      macroCall: vineStyleMacroCall,
    })

    // Resolve external style file language from extension
    if (isExternalFilePathSource) {
      vineCompFnCtx.externalStyleFilePaths.push(styleSource)
      const fileExt = SUPPORTED_STYLE_FILE_EXTS.find(ext => styleSource.endsWith(ext))
      if (fileExt) {
        styleMeta.lang = fileExt.slice(1) as VineStyleLang
      }
      else {
        vineCompilerHooks.onError(
          vineErr({ vineFileCtx, vineCompFnCtx }, {
            msg: 'Invalid external style file',
            location: getNodeLocation(vineFileCtx, vineStyleArg),
          }),
        )
      }
    }

    // Collect style metadata on the file context
    if (vineCompFnCtx.scopeId) {
      vineFileCtx.styleDefine[vineCompFnCtx.scopeId] ??= []
      vineFileCtx.styleDefine[vineCompFnCtx.scopeId].push(styleMeta)
    }
    if (isExternalFilePathSource) {
      continue
    }

    // Collect CSS v-bind variables
    const cssvarsValueList = parseCssVars([styleSource])
    if (cssvarsValueList.length > 0) {
      vineCompFnCtx.cssBindings ??= {}
      cssvarsValueList.forEach((value) => {
        vineCompFnCtx.cssBindings![value] = hashId(`${vineCompFnCtx.fnName}__${value}`)
      })
    }
  }
}
