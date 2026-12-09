import { UserProfileImage } from '@carbon/ibm-products';
import { Group } from '@carbon/react/icons';

export function Avatars() {
  return (
    <div>
      <UserProfileImage initials="AL" size="md" kind="user" theme="light" />
      <UserProfileImage initials="Ada Lovelace" icon={Group} theme="dark" />
      <UserProfileImage kind="group" size="lg" theme="light" />
    </div>
  );
}
