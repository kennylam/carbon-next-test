import { CheckmarkFilled } from '@carbon/icons-react';
import {
  StructuredListBody,
  StructuredListCell,
  StructuredListHead,
  StructuredListInput,
  StructuredListRow,
  StructuredListWrapper,
} from '@carbon/react';

const regions = [
  { id: 'us-east', name: 'US East', latency: '12 ms' },
  { id: 'eu-de', name: 'Frankfurt', latency: '85 ms' },
];

/** The v11 selectable StructuredList pattern: input + checkmark cell last. */
export function RegionList() {
  return (
    <StructuredListWrapper selection aria-label="Regions">
      <StructuredListHead>
        <StructuredListRow head>
          <StructuredListCell head>Region</StructuredListCell>
          <StructuredListCell head>Latency</StructuredListCell>
          <StructuredListCell head>{''}</StructuredListCell>
        </StructuredListRow>
      </StructuredListHead>
      <StructuredListBody>
        {regions.map((region) => (
          <StructuredListRow key={region.id}>
            <StructuredListCell>{region.name}</StructuredListCell>
            <StructuredListCell>{region.latency}</StructuredListCell>
            <StructuredListInput
              id={`region-${region.id}`}
              name="region"
              title={region.name}
            />
            <StructuredListCell>
              <CheckmarkFilled
                className="cds--structured-list-svg"
                aria-label="Selected"
              />
            </StructuredListCell>
          </StructuredListRow>
        ))}
      </StructuredListBody>
    </StructuredListWrapper>
  );
}
