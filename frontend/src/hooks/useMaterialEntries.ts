import { useState, useCallback } from 'react';

// One input of a credential refresh: a client id, a private key and so on.
// Whether it is secret is a property of the entry and not of the text of its
// key. Kept by key, an entry stopped being secret the moment its key was
// edited: its value was then shown as plain text and sent as plain material.
//
// A secret entry is typed in, or supplied by a workspace secret: secretName is
// then the name of that secret ('' until one is chosen) and the entry has no
// value of its own. undefined is an entry that is typed in.
export type MaterialEntry = {
  key: string;
  value: string;
  secret: boolean;
  secretName?: string;
};

export const useMaterialEntries = () => {
  const [materialEntries, setMaterialEntries] = useState<MaterialEntry[]>([]);

  const update = useCallback(
    (index: number, change: Partial<MaterialEntry>) =>
      setMaterialEntries((prev) =>
        prev.map((entry, i) => (i === index ? { ...entry, ...change } : entry)),
      ),
    [],
  );

  const addEntry = useCallback(() => {
    setMaterialEntries((prev) => [
      ...prev,
      { key: '', value: '', secret: false },
    ]);
  }, []);

  const removeEntry = useCallback((index: number) => {
    setMaterialEntries((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const updateKey = useCallback(
    (index: number, key: string) => update(index, { key }),
    [update],
  );

  const updateValue = useCallback(
    (index: number, value: string) => update(index, { value }),
    [update],
  );

  // An entry that is no longer secret cannot come from a workspace secret:
  // only secret material can.
  const toggleSecret = useCallback(
    (index: number, secret: boolean) =>
      update(index, secret ? { secret } : { secret, secretName: undefined }),
    [update],
  );

  // Takes an entry's value from the named workspace secret, or with undefined
  // goes back to a value that is typed in. What was typed is dropped when a
  // secret takes over: the request must not carry both.
  const setSecretName = useCallback(
    (index: number, secretName: string | undefined) =>
      update(
        index,
        secretName === undefined
          ? { secretName }
          : { secretName, value: '', secret: true },
      ),
    [update],
  );

  const reset = useCallback(() => {
    setMaterialEntries([]);
  }, []);

  // Replaces every entry with the named ones, values empty, for a form that
  // knows which material is needed and which of it is secret.
  const replace = useCallback((keys: string[], secrets: string[]) => {
    setMaterialEntries(
      keys.map((key) => ({ key, value: '', secret: secrets.includes(key) })),
    );
  }, []);

  // The material as the request carries it. An entry without a key is not
  // material, a key given twice keeps its last value, and an entry a
  // workspace secret supplies is not here but in toMaterialSecrets.
  const toMaterialMap = useCallback(
    (): Record<string, string> =>
      Object.fromEntries(
        materialEntries
          .filter((entry) => entry.key && entry.secretName === undefined)
          .map((entry) => [entry.key, entry.value]),
      ),
    [materialEntries],
  );

  // The material workspace secrets supply: material key to secret name. An
  // entry with no secret chosen yet is left out; the form does not submit
  // while there is one.
  const toMaterialSecrets = useCallback(
    (): Record<string, string> =>
      Object.fromEntries(
        materialEntries
          .filter((entry) => entry.key && entry.secretName)
          .map((entry) => [entry.key, entry.secretName as string]),
      ),
    [materialEntries],
  );

  // The keys of the material that is secret. A key given twice is secret when
  // any entry of that key is marked so: the value that is sent may be the one
  // that was meant to be hidden.
  const getSecretMaterialKeys = useCallback(
    (): string[] => [
      ...new Set(
        materialEntries
          .filter((entry) => entry.key && entry.secret)
          .map((entry) => entry.key),
      ),
    ],
    [materialEntries],
  );

  return {
    materialEntries,
    addEntry,
    removeEntry,
    updateKey,
    updateValue,
    toggleSecret,
    reset,
    replace,
    setSecretName,
    toMaterialMap,
    toMaterialSecrets,
    getSecretMaterialKeys,
  };
};
