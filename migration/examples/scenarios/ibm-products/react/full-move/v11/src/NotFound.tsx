import { HTTPError404 } from '@carbon/ibm-products';

export function NotFound() {
  return (
    <HTTPError404
      errorCodeLabel="Error 404"
      title="Page not found"
      description="The project you asked for doesn't exist."
      links={[{ href: '/projects', text: 'All projects' }]}
    />
  );
}
