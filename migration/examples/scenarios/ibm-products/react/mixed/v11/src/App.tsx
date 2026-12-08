import { useState } from 'react';
import { Button } from '@carbon/react';
import { ProjectCard } from './ProjectCard';
import { ProjectPanel } from './ProjectPanel';

export default function App() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ProjectCard onOpen={() => setOpen(true)} />
      <Button onClick={() => setOpen(true)}>Details</Button>
      <ProjectPanel open={open} onClose={() => setOpen(false)} />
    </>
  );
}
