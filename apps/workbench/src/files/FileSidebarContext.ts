import { createContext } from 'react';

// The layout owns visibility; the file sidebar owns its collapse control.
export default createContext<(() => void) | null>(null);
