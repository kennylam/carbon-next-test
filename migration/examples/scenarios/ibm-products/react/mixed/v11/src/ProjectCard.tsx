import { ExpressiveCard, TagSet, UserProfileImage } from '@carbon/ibm-products';

const tags = ['frontend', 'design-system', 'react', 'accessibility', 'v12'];

/** ExpressiveCard and TagSet are deprecated in v12; UserProfileImage is renamed. */
export function ProjectCard({ onOpen }: { onOpen: () => void }) {
  return (
    <ExpressiveCard
      title="Project Alpha"
      label="Platform"
      primaryButtonText="Open"
      onPrimaryButtonClick={onOpen}>
      <UserProfileImage
        initials="AL"
        size="md"
        kind="user"
        theme="light"
        tooltipText="Ada Lovelace"
      />
      <TagSet
        maxVisible={3}
        overflowAlign="bottom"
        tags={tags.map((label) => ({ label, type: 'blue' as const }))}
      />
    </ExpressiveCard>
  );
}
