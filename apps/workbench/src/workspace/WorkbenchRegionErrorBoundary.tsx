import React from 'react';
import { withTranslation } from '@molbench/i18n';
import { Alert, AlertTitle, Button, Typography } from '@mui/material';

// Display failures must not unmount the shared project runtime or file toolbar.
type Props = React.PropsWithChildren<{ name: string; onClose?: () => void } & import('react-i18next').WithTranslation<'collab'>>;
class WorkbenchRegionErrorBoundary extends React.Component<Props, { error: unknown; closed: boolean }> {
  state: { error: unknown; closed: boolean } = { error: null, closed: false };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error(error, info.componentStack); }
  render() {
    if (this.state.closed) return null;
    if (!this.state.error) return this.props.children;
    const { t, name, onClose } = this.props;
    return <Alert severity="error" sx={{ m: 1 }} action={<Button color="primary" onClick={() => {
      this.setState({ closed: true }); onClose?.();
    }}>{t('regionError.close')}</Button>}>
      <AlertTitle>{t('regionError.title', { name })}</AlertTitle>
      <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{String((typeof this.state.error === 'object' && 'message' in this.state.error && this.state.error.message) || this.state.error)}</Typography>
      <Typography variant="body2">{t('regionError.preserved')}</Typography>
    </Alert>;
  }
}
export default withTranslation('collab')(WorkbenchRegionErrorBoundary);
