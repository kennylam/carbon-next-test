import {
  AILabel,
  AILabelContent,
  ComboBox,
  Dropdown,
  Search,
  TextInput,
} from '@carbon/react';

const regions = ['Americas', 'Europe', 'Asia Pacific'];
const statuses = ['Active', 'Paused', 'Archived'];

interface FiltersProps {
  onChange: (field: string, value: string | null) => void;
}

/** A filter bar written against v11 with props deprecated in v11. */
export function Filters({ onChange }: FiltersProps) {
  return (
    <form className="filters" aria-label="Filters">
      <ComboBox
        id="region"
        titleText="Region"
        items={regions}
        light
        onChange={({ selectedItem }) =>
          onChange('region', selectedItem ?? null)
        }
      />
      <Dropdown
        id="status"
        titleText="Status"
        label="Choose a status"
        items={statuses}
        light
        ariaLabel="Status filter"
        onChange={({ selectedItem }) =>
          onChange('status', selectedItem ?? null)
        }
      />
      <TextInput
        id="owner"
        labelText="Owner"
        light
        slug={
          <AILabel>
            <AILabelContent>Suggested by AI</AILabelContent>
          </AILabel>
        }
        onChange={(event) => onChange('owner', event.target.value)}
      />
      <Search
        labelText="Search"
        placeholder="Search projects"
        role="searchbox"
        onChange={(event) =>
          onChange('query', (event.target as HTMLInputElement).value)
        }
      />
    </form>
  );
}
