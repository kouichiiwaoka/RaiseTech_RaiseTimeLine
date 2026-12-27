/**
 * Strykerの除外の部品。フックの空の依存の配列（useEffect(..., [])など）を変異させない。
 * Strykerは[]を決まった文字の入った配列に変えるが、毎回同じ値のため、作り直されない動きは変わらない。
 * ほかの空の配列（初期値など）は動きが変わりうるため、外さない。
 */
const HOOKS = new Set(['useEffect', 'useCallback', 'useMemo']);

export const strykerPlugins = [
  {
    kind: 'Ignore',
    name: 'empty-deps',
    value: {
      shouldIgnore(path) {
        if (!path.isArrayExpression() || path.node.elements.length > 0) return undefined;
        const isDeps = path.listKey === 'arguments' && path.key === 1 && HOOKS.has(path.parent.callee?.name);
        return isDeps ? '空の依存の配列は、中身を変えても毎回同じ値になる' : undefined;
      },
    },
  },
];
