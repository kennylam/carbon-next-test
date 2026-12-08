import { Add } from '@carbon/icons-react';
import {
  StructuredListBody,
  StructuredListCell,
  StructuredListHead,
  StructuredListInput,
  StructuredListRow,
  StructuredListWrapper,
} from '@carbon/react';

const regions = [{ id: 'us-east', name: 'US East' }];

function renderRow(region) {
  return (
    <StructuredListRow key={region.id} selection>
      <StructuredListCell>{region.name}</StructuredListCell>
      <StructuredListInput id={region.id} name="region" />
    </StructuredListRow>
  );
}

export function RegionList() {
  return (
    <StructuredListWrapper selection aria-label="Regions">
      <StructuredListHead>
        <StructuredListRow head selection>
          <StructuredListCell head>Region</StructuredListCell>
        </StructuredListRow>
      </StructuredListHead>
      <StructuredListBody>
        {regions.map((region) => (
          <StructuredListRow key={region.id} selection>
            <StructuredListCell>{region.name}</StructuredListCell>
            <StructuredListInput id={region.id} name="region" />
          </StructuredListRow>
        ))}
        {regions.map(renderRow)}
      </StructuredListBody>
    </StructuredListWrapper>
  );
}

// Not selectable: unchanged.
export function Plain() {
  return (
    <StructuredListWrapper>
      <StructuredListBody>
        <StructuredListRow>
          <StructuredListCell>
            <Add />
          </StructuredListCell>
        </StructuredListRow>
      </StructuredListBody>
    </StructuredListWrapper>
  );
}
