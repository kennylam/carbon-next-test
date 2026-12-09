import { useState } from 'react';
import { Button } from '@carbon/react';
import { NotFound } from './NotFound';
import { ProjectPanel } from './ProjectPanel';

export default function App({ missing = false }: { missing?: boolean }) {
  const [open, setOpen] = useState(false);
  if (missing) return <NotFound />;
  return (
    <>
      <Button onClick={() => setOpen(true)}>Details</Button>
      <ProjectPanel open={open} onClose={() => setOpen(false)} />
    </>
  );
}
