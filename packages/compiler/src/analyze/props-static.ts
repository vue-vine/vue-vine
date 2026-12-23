import type {
  Identifier,
  StringLiteral,
  TSInterfaceDeclaration,
  TSPropertySignature,
  TSType,
  TSTypeAliasDeclaration,
  TSTypeElement,
} from '@babel/types'
import type { VineFileCtx } from '../types'
import {
  isBigIntLiteral,
  isBooleanLiteral,
  isClassDeclaration,
  isExportNamedDeclaration,
  isIdentifier,
  isNumericLiteral,
  isStringLiteral,
  isTemplateLiteral,
  isTSAnyKeyword,
  isTSArrayType,
  isTSBigIntKeyword,
  isTSBooleanKeyword,
  isTSConstructorType,
  isTSEnumDeclaration,
  isTSFunctionType,
  isTSInterfaceDeclaration,
  isTSLiteralType,
  isTSNeverKeyword,
  isTSNullKeyword,
  isTSNumberKeyword,
  isTSObjectKeyword,
  isTSParenthesizedType,
  isTSPropertySignature,
  isTSStringKeyword,
  isTSSymbolKeyword,
  isTSTupleType,
  isTSTypeAliasDeclaration,
  isTSTypeAnnotation,
  isTSTypeLiteral,
  isTSTypeOperator,
  isTSTypeReference,
  isTSUndefinedKeyword,
  isTSUnionType,
  isTSUnknownKeyword,
  isTSVoidKeyword,
  isUnaryExpression,
} from '@babel/types'

export interface StaticResolvedPropMember {
  member: TSPropertySignature
  key: Identifier | StringLiteral
  isMaybeBool: boolean
}

interface StaticTypeAnalysisResult {
  canResolveStatically: boolean
  isMaybeBool: boolean
}

const STATIC_NON_BOOL: StaticTypeAnalysisResult = {
  canResolveStatically: true,
  isMaybeBool: false,
}

const STATIC_BOOL: StaticTypeAnalysisResult = {
  canResolveStatically: true,
  isMaybeBool: true,
}

const CANNOT_RESOLVE_STATICALLY: StaticTypeAnalysisResult = {
  canResolveStatically: false,
  isMaybeBool: false,
}

function isBooleanStringLiteralValue(value: string): boolean {
  return value === 'true' || value === 'false'
}

/**
 * Statically analyze a Babel TSType node to determine whether `isMaybeBool`
 * can be proven without invoking ts-morph.
 */
export function analyzeStaticPropType(typeNode: TSType): StaticTypeAnalysisResult {
  if (isTSBooleanKeyword(typeNode)) {
    return STATIC_BOOL
  }

  if (
    isTSStringKeyword(typeNode)
    || isTSNumberKeyword(typeNode)
    || isTSSymbolKeyword(typeNode)
    || isTSBigIntKeyword(typeNode)
    || isTSNullKeyword(typeNode)
    || isTSUndefinedKeyword(typeNode)
    || isTSVoidKeyword(typeNode)
    || isTSAnyKeyword(typeNode)
    || isTSUnknownKeyword(typeNode)
    || isTSNeverKeyword(typeNode)
    || isTSObjectKeyword(typeNode)
  ) {
    return STATIC_NON_BOOL
  }

  if (isTSLiteralType(typeNode)) {
    const { literal } = typeNode
    if (isBooleanLiteral(literal)) {
      return STATIC_BOOL
    }
    if (isStringLiteral(literal)) {
      return isBooleanStringLiteralValue(literal.value) ? STATIC_BOOL : STATIC_NON_BOOL
    }
    if (isNumericLiteral(literal) || isBigIntLiteral(literal) || isUnaryExpression(literal)) {
      return STATIC_NON_BOOL
    }
    if (isTemplateLiteral(literal)) {
      if (literal.expressions.length === 0 && literal.quasis.length === 1) {
        const value = literal.quasis[0].value.cooked ?? literal.quasis[0].value.raw
        return isBooleanStringLiteralValue(value) ? STATIC_BOOL : STATIC_NON_BOOL
      }
      return CANNOT_RESOLVE_STATICALLY
    }
    return CANNOT_RESOLVE_STATICALLY
  }

  if (isTSParenthesizedType(typeNode)) {
    return analyzeStaticPropType(typeNode.typeAnnotation)
  }

  if (isTSUnionType(typeNode)) {
    let isMaybeBool = false
    for (const unionMember of typeNode.types) {
      const result = analyzeStaticPropType(unionMember)
      if (!result.canResolveStatically) {
        return CANNOT_RESOLVE_STATICALLY
      }
      if (result.isMaybeBool) {
        isMaybeBool = true
      }
    }
    return isMaybeBool ? STATIC_BOOL : STATIC_NON_BOOL
  }

  if (
    isTSArrayType(typeNode)
    || isTSTupleType(typeNode)
    || isTSTypeLiteral(typeNode)
    || isTSFunctionType(typeNode)
    || isTSConstructorType(typeNode)
  ) {
    return STATIC_NON_BOOL
  }

  if (
    isTSTypeOperator(typeNode)
    && typeNode.operator === 'readonly'
    && (isTSArrayType(typeNode.typeAnnotation) || isTSTupleType(typeNode.typeAnnotation))
  ) {
    return STATIC_NON_BOOL
  }

  return CANNOT_RESOLVE_STATICALLY
}

function findUniqueTopLevelPropsDecl(
  vineFileCtx: VineFileCtx,
  targetName: string,
): TSInterfaceDeclaration | TSTypeAliasDeclaration | undefined {
  let matchedDecl: TSInterfaceDeclaration | TSTypeAliasDeclaration | undefined

  for (const stmt of vineFileCtx.root.program.body) {
    const decl = isExportNamedDeclaration(stmt) ? stmt.declaration : stmt
    if (!decl) {
      continue
    }

    // Bail out on class/enum declarations with the same name to avoid declaration merging
    if (
      (isClassDeclaration(decl) || isTSEnumDeclaration(decl))
      && decl.id?.name === targetName
    ) {
      return undefined
    }

    if (
      (isTSInterfaceDeclaration(decl) || isTSTypeAliasDeclaration(decl))
      && decl.id.name === targetName
    ) {
      // Bail out on merged interface or duplicate declarations
      if (matchedDecl) {
        return undefined
      }
      matchedDecl = decl
    }
  }

  return matchedDecl
}

function extractSimpleDeclMembers(
  decl: TSInterfaceDeclaration | TSTypeAliasDeclaration,
): TSTypeElement[] | undefined {
  if (decl.typeParameters && decl.typeParameters.params.length > 0) {
    return undefined
  }

  if (isTSInterfaceDeclaration(decl)) {
    if (decl.extends && decl.extends.length > 0) {
      return undefined
    }
    return decl.body.body
  }

  if (!isTSTypeLiteral(decl.typeAnnotation)) {
    return undefined
  }
  return decl.typeAnnotation.members
}

/**
 * Try to statically resolve a simple same-file `interface` or `type` props definition
 * without invoking ts-morph. Returns `undefined` if ts-morph fallback is required.
 */
export function resolveStaticSameFileProps(
  vineFileCtx: VineFileCtx,
  typeAnnotation: TSType,
): StaticResolvedPropMember[] | undefined {
  if (!isTSTypeReference(typeAnnotation)) {
    return undefined
  }

  if (
    !isIdentifier(typeAnnotation.typeName)
    || (typeAnnotation.typeArguments && typeAnnotation.typeArguments.params.length > 0)
  ) {
    return undefined
  }

  const targetName = typeAnnotation.typeName.name
  if (vineFileCtx.userImports[targetName]) {
    return undefined
  }

  const matchedDecl = findUniqueTopLevelPropsDecl(vineFileCtx, targetName)
  if (!matchedDecl) {
    return undefined
  }

  const members = extractSimpleDeclMembers(matchedDecl)
  if (!members) {
    return undefined
  }

  const resolvedMembers: StaticResolvedPropMember[] = []
  for (const member of members) {
    if (
      !isTSPropertySignature(member)
      || member.computed
      || (!isIdentifier(member.key) && !isStringLiteral(member.key))
      || !isTSTypeAnnotation(member.typeAnnotation)
    ) {
      return undefined
    }

    const analysis = analyzeStaticPropType(member.typeAnnotation.typeAnnotation)
    if (!analysis.canResolveStatically) {
      return undefined
    }

    resolvedMembers.push({
      member,
      key: member.key,
      isMaybeBool: analysis.isMaybeBool,
    })
  }

  return resolvedMembers
}
