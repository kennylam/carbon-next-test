import { ExpressiveCard, ProductiveCard, TagSet } from '@carbon/ibm-products';
import { Tag } from '@carbon/react';
import { Launch } from '@carbon/react/icons';

export function Cards({ open, name }: { open: () => void; name: string }) {
  return (
    <>
      <ExpressiveCard
        title={name}
        label="Project"
        description="Updated today"
        primaryButtonText="Open"
        onPrimaryButtonClick={open}
        secondaryButtonText="Docs"
        secondaryButtonHref="/docs"
        secondaryButtonIcon={Launch}>
        <Tag>Active</Tag>
      </ExpressiveCard>
      <ProductiveCard title="Usage" primaryButtonText="View" onPrimaryButtonClick={open} className="usage" />
      <TagSet tags={[]} />
    </>
  );
}
