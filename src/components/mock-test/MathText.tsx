import { Fragment, type ReactNode } from 'react'
import katex from 'katex'

/** Safe standalone replacement for the website's omitted MathText component. */
export function MathText({ text, preserveWhitespace = true }: { text: string; preserveWhitespace?: boolean; lenientMath?: boolean }) {
  const tokens = text.split(/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^\n$]+\$|\*\*[^*]+\*\*|`[^`]+`)/g)
  const nodes: ReactNode[] = tokens.map((token, index) => {
    if (token.startsWith('**') && token.endsWith('**')) return <strong key={index}>{token.slice(2, -2)}</strong>
    if (token.startsWith('`') && token.endsWith('`')) return <code key={index} className="rounded bg-paper-2 px-1">{token.slice(1, -1)}</code>
    const display = token.startsWith('$$') || token.startsWith('\\[')
    const math = display || token.startsWith('\\(') || /^\$[^$]/.test(token)
    if (!math) return <Fragment key={index}>{token}</Fragment>
    const value = token.slice(display || token.startsWith('\\(') ? 2 : 1, display || token.startsWith('\\(') ? -2 : -1)
    try {
      const html = katex.renderToString(value, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, maxExpand: 300, maxSize: 12, output: 'htmlAndMathml' })
      return <span key={index} className={display ? 'cly-math-display' : 'cly-math-inline'} dangerouslySetInnerHTML={{ __html: html }} />
    } catch { return <Fragment key={index}>{token}</Fragment> }
  })
  return <span className={preserveWhitespace ? 'whitespace-pre-wrap' : undefined}>{nodes}</span>
}
