declare module 'tg-use-local-storage-state' {
  import type { Dispatch, SetStateAction } from 'react';
  // Version 16 ships this API's declarations, but its exports map omits their entry.
  export default function useLocalStorageState<T>(key: string, options: { defaultValue: T; ssr?: boolean; isSimpleString?: boolean }): [T, Dispatch<SetStateAction<T>>, { isPersistent: boolean; removeItem: () => void }];
}
