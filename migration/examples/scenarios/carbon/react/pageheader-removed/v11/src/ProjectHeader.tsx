import {
  Breadcrumb,
  BreadcrumbItem,
  preview__PageHeader as PageHeader,
} from '@carbon/react';
import './project-header.scss';

/** Uses the v11 deprecated PageHeader namespace, removed in v12. */
export function ProjectHeader() {
  return (
    <PageHeader.Root className="project-header">
      <PageHeader.BreadcrumbBar>
        <Breadcrumb>
          <BreadcrumbItem href="#">Projects</BreadcrumbItem>
          <BreadcrumbItem href="#" isCurrentPage>
            Project Alpha
          </BreadcrumbItem>
        </Breadcrumb>
      </PageHeader.BreadcrumbBar>
      <PageHeader.Content title="Project Alpha">
        <PageHeader.ContentText subtitle="Owned by the platform team">
          Everything about Project Alpha in one place.
        </PageHeader.ContentText>
      </PageHeader.Content>
    </PageHeader.Root>
  );
}
