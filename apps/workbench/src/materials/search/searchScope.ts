export type StoredSearchScope = 'opened' | 'project' | 'library';
export type SearchScope = StoredSearchScope | 'current' | 'external';
export type SearchScopeRequest = { scope?: SearchScope; roots?: string[]; folder?: string };
