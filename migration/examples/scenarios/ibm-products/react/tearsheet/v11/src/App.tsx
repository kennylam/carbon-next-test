import { useState } from 'react';
import { Button } from '@carbon/react';
import { CreateProject } from './CreateProject';
import { EditDetails } from './EditDetails';

export default function App() {
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <Button onClick={() => setEditing(true)}>Edit details</Button>
      <Button kind="secondary" onClick={() => setCreating(true)}>
        New project
      </Button>
      <EditDetails
        open={editing}
        onClose={() => setEditing(false)}
        onSave={() => setEditing(false)}
      />
      <CreateProject open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
