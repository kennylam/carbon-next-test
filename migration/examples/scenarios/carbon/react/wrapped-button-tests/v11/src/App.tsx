import { Add, TrashCan } from '@carbon/icons-react';
import { MyButton } from './components/MyButton';

export default function App() {
  return (
    <div className="actions">
      <MyButton icon={Add} onClick={() => {}}>
        Create project
      </MyButton>
      <MyButton icon={TrashCan} tone="danger" onClick={() => {}}>
        Delete
      </MyButton>
      <MyButton tone="quiet" onClick={() => {}}>
        Cancel
      </MyButton>
    </div>
  );
}
