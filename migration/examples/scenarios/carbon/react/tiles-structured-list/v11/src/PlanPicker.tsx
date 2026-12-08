import { RadioTile, TileGroup } from '@carbon/react';

const plans = [
  { id: 'lite', name: 'Lite', price: 'Free' },
  { id: 'standard', name: 'Standard', price: '$20/month' },
  { id: 'enterprise', name: 'Enterprise', price: 'Contact us' },
];

export function PlanPicker({ onSelect }: { onSelect: (id: string) => void }) {
  return (
    <TileGroup
      legend="Plan"
      name="plan"
      onChange={(value) => onSelect(String(value))}>
      {plans.map((plan) => (
        <RadioTile key={plan.id} id={`plan-${plan.id}`} value={plan.id}>
          <strong>{plan.name}</strong>
          <p>{plan.price}</p>
        </RadioTile>
      ))}
    </TileGroup>
  );
}
