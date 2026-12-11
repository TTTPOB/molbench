import { useConfig } from './useConfig';

export default function useBackendRoute() {
  const { algorithmApiBasePath } = useConfig();
  return (path: string) => new URL(path.replace(/\/$/, ''), new URL(algorithmApiBasePath, window.location.origin)).href;
}
