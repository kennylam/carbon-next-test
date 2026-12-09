import { UserProfileImage } from '@carbon/ibm-products';

export function Avatars() {
  return (
    <div>
      <UserProfileImage initials="AL" size="md" theme="light" />
      <UserProfileImage initials="Ada Lovelace" theme="dark" />
      <UserProfileImage kind="group" size="lg" theme="light" />
    </div>
  );
}
