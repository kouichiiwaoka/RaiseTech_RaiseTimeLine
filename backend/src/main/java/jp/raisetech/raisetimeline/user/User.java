package jp.raisetech.raisetimeline.user;

/** usersの1行。password_hashはログインの照合だけに使い、応答に入れない。 */
public record User(Long id, String email, String passwordHash, String handle, String displayName, String bio) {}
