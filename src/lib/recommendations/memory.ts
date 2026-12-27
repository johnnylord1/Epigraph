/**
 * Answers kept with the object they are about, and dropped with it. A recommendation pass asks the same of
 * the same works for every row; the objects are never changed after they are built.
 */
export function rememberFor<K extends object, V>(compute: (key: K) => V): (key: K) => V {
  const known = new WeakMap<K, { value: V }>();
  return (key) => {
    let answer = known.get(key);
    if (!answer) {
      answer = { value: compute(key) };
      known.set(key, answer);
    }
    return answer.value;
  };
}

/** The same for answers that also depend on something else: asked again once any of it is another value. */
export function rememberWith<K extends object, I extends readonly unknown[], V>(
  compute: (key: K, ...inputs: I) => V,
): (key: K, ...inputs: I) => V {
  const known = new WeakMap<K, { inputs: I; value: V }>();
  return (key, ...inputs) => {
    let answer = known.get(key);
    if (!answer || inputs.some((input, index) => !Object.is(input, answer!.inputs[index]))) {
      answer = { inputs, value: compute(key, ...inputs) };
      known.set(key, answer);
    }
    return answer.value;
  };
}

/** The same for text (tags repeat across works and passes); starts over once it holds `limit` answers. */
export function rememberForText<V>(compute: (text: string) => V, limit = 5_000): (text: string) => V {
  const known = new Map<string, V>();
  return (text) => {
    let answer = known.get(text);
    if (answer === undefined) {
      answer = compute(text);
      if (known.size >= limit) known.clear();
      known.set(text, answer);
    }
    return answer;
  };
}
