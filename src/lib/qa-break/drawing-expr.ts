/**
 * The short sums a drawing file may write in place of a number
 * (`"sqrt(3)"`, `"(0 + 40 + 12.5) / 3"`) and the graphs it draws
 * (`"abs(x - 2) + 4"`). A small reader of its own, so nothing in a data file
 * is ever run as code: numbers, `x`, `pi`, + - * / ^, brackets, a few
 * functions of one number, and `max` / `min` of several.
 */

const FUNCTIONS: Record<string, (v: number) => number> = {
    abs: Math.abs,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    sin: (v) => Math.sin((v * Math.PI) / 180),
    cos: (v) => Math.cos((v * Math.PI) / 180),
    tan: (v) => Math.tan((v * Math.PI) / 180),
    ln: Math.log,
    log: Math.log10,
    log2: Math.log2,
    exp: Math.exp,
    floor: Math.floor,
    ceil: Math.ceil,
}

/** Functions of several numbers. */
const MANY: Record<string, (...v: number[]) => number> = { max: Math.max, min: Math.min }

type Token = { type: 'num'; value: number } | { type: 'name'; value: string } | { type: 'op'; value: string }

function tokenize(source: string): Token[] {
    const tokens: Token[] = []
    let i = 0
    while (i < source.length) {
        const ch = source[i]
        if (/\s/.test(ch)) {
            i++
        } else if (/[0-9.]/.test(ch)) {
            const match = /^\d*\.?\d+(e[+-]?\d+)?|^\d+\.?/i.exec(source.slice(i))
            if (!match) throw new Error(`cannot read a number at "${source.slice(i)}"`)
            tokens.push({ type: 'num', value: Number(match[0]) })
            i += match[0].length
        } else if (/[a-z]/i.test(ch)) {
            const match = /^[a-z][a-z0-9]*/i.exec(source.slice(i))!
            tokens.push({ type: 'name', value: match[0] })
            i += match[0].length
        } else if ('+-*/^(),'.includes(ch)) {
            tokens.push({ type: 'op', value: ch })
            i++
        } else {
            throw new Error(`"${ch}" is not allowed in "${source}"`)
        }
    }
    return tokens
}

type Node = (x: number) => number

/** Reads an expression once; the result is a function of x, fast enough to draw a graph. */
export function compileExpr(source: string): Node {
    const tokens = tokenize(source)
    let at = 0
    const peek = () => tokens[at]
    const isOp = (value: string) => peek()?.type === 'op' && peek()!.value === value
    const expect = (value: string) => {
        if (!isOp(value)) throw new Error(`expected "${value}" in "${source}"`)
        at++
    }

    // sum := term (('+' | '-') term)*
    function sum(): Node {
        let left = term()
        while (isOp('+') || isOp('-')) {
            const op = tokens[at++].value
            const right = term()
            const l = left
            left = op === '+' ? (x) => l(x) + right(x) : (x) => l(x) - right(x)
        }
        return left
    }
    // term := unary (('*' | '/' | implied) unary)*
    function term(): Node {
        let left = unary()
        for (;;) {
            if (isOp('*') || isOp('/')) {
                const op = tokens[at++].value
                const right = unary()
                const l = left
                left = op === '*' ? (x) => l(x) * right(x) : (x) => l(x) / right(x)
            } else if (peek() && (peek()!.type === 'num' || peek()!.type === 'name' || isOp('('))) {
                // "2x", "2(x + 1)", "3sqrt(2)"
                const right = unary()
                const l = left
                left = (x) => l(x) * right(x)
            } else {
                return left
            }
        }
    }
    // unary := '-' unary | power
    function unary(): Node {
        if (isOp('-')) {
            at++
            const inner = unary()
            return (x) => -inner(x)
        }
        if (isOp('+')) {
            at++
            return unary()
        }
        return power()
    }
    // power := atom ('^' unary)?
    function power(): Node {
        const base = atom()
        if (isOp('^')) {
            at++
            const exponent = unary()
            return (x) => Math.pow(base(x), exponent(x))
        }
        return base
    }
    function atom(): Node {
        const token = peek()
        if (!token) throw new Error(`"${source}" ends too soon`)
        if (token.type === 'num') {
            at++
            const value = token.value
            return () => value
        }
        if (token.type === 'name') {
            at++
            if (token.value === 'x') return (x) => x
            if (token.value === 'pi') return () => Math.PI
            const many = MANY[token.value]
            if (many) {
                expect('(')
                const args = [sum()]
                while (isOp(',')) {
                    at++
                    args.push(sum())
                }
                expect(')')
                return (x) => many(...args.map((arg) => arg(x)))
            }
            const fn = FUNCTIONS[token.value]
            if (!fn) throw new Error(`"${token.value}" is not a known name in "${source}"`)
            expect('(')
            const inner = sum()
            expect(')')
            return (x) => fn(inner(x))
        }
        if (isOp('(')) {
            at++
            const inner = sum()
            expect(')')
            return inner
        }
        throw new Error(`unexpected "${token.value}" in "${source}"`)
    }

    const node = sum()
    if (at !== tokens.length) throw new Error(`unexpected "${tokens[at].value}" in "${source}"`)
    return node
}

/** A number a drawing writes as a number or a short sum. */
export function num(value: number | string): number {
    if (typeof value === 'number') return value
    return compileExpr(value)(0)
}
