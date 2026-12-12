package jp.raisetech.raisetimeline.auth;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Service;

/**
 * アクセストークン（JWT、HS256）を作り、ログアウトのために読む。
 * 中身は sub（ユーザーのid）・sid（リフレッシュトークンの系列のid）・iat・exp。
 * 要求ごとの検証はSpring Securityのリソースサーバーが、SecurityConfigのJwtDecoderで行う。
 */
@Service
public class JwtService {

    static final String SID = "sid";

    private final JwtEncoder encoder;
    private final JwtDecoder decoderIgnoringExpiry;
    private final JwtProperties properties;
    private final Clock clock;

    public JwtService(JwtEncoder encoder, SecurityConfig.ExpiryIgnoringDecoder decoderIgnoringExpiry,
            JwtProperties properties, Clock clock) {
        this.encoder = encoder;
        this.decoderIgnoringExpiry = decoderIgnoringExpiry.decoder();
        this.properties = properties;
        this.clock = clock;
    }

    public String issue(long userId, UUID familyId) {
        Instant now = clock.instant();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .subject(Long.toString(userId))
                .claim(SID, familyId.toString())
                .issuedAt(now)
                .expiresAt(now.plus(properties.accessTokenTtl()))
                .build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    public long expiresInSeconds() {
        return properties.accessTokenTtl().toSeconds();
    }

    /**
     * ログアウトのために系列のidを読む。期限切れでも署名と中身が正しければ受け付ける
     * （画面を開いたまま5分過ぎた後でもログアウトできるようにするため）。正しくなければnull。
     */
    public UUID familyIdIgnoringExpiry(String token) {
        try {
            Jwt jwt = decoderIgnoringExpiry.decode(token);
            return UUID.fromString(jwt.getClaimAsString(SID));
        } catch (JwtException | IllegalArgumentException e) {
            return null;
        }
    }
}
