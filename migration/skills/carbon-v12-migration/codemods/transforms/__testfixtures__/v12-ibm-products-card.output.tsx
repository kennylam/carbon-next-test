import { TagSet } from '@carbon/ibm-products';
import { Tag, preview__Card, Button } from '@carbon/react';
import { Launch } from '@carbon/react/icons';

const { Card } = preview__Card;

export function Cards({ open, name }: { open: () => void; name: string }) {
  return (
    <>
      <Card density="expressive">
        <Card.Header>
          <Card.Title label="Project" description="Updated today">{name}</Card.Title>
        </Card.Header>
        <Card.Body>
          <Tag>Active</Tag>
        </Card.Body>
        <Card.Footer>
          <Button kind="secondary" size="md" href="/docs" renderIcon={Launch}>Docs</Button>
          <Button kind="primary" size="md" onClick={open}>Open</Button>
        </Card.Footer>
      </Card>
      <Card className="usage">
        <Card.Header>
          <Card.Title>Usage</Card.Title>
        </Card.Header>
        <Card.Footer>
          <Button kind="ghost" size="md" onClick={open}>View</Button>
        </Card.Footer>
      </Card>
      <TagSet tags={[]} />
    </>
  );
}
