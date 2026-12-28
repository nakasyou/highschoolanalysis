import { Link } from "@void/react";

export default function DisclaimerPage() {
  return (
    <article className="disclaimer-page">
      <header className="disclaimer-header">
        <h1>免責事項</h1>
        <p>High School Analysis（以下「本サイト」）のご利用にあたっての注意事項です。</p>
      </header>

      <section className="disclaimer-section">
        <h2>情報の正確性について</h2>
        <p>
          本サイトに掲載している各高等学校の校則・属性データ・スコア等は、外部公開情報（
          <a href="https://www.kousoku.org/" target="_blank" rel="noreferrer">
            kousoku.org
          </a>
          、
          <a href="https://www.minkou.jp/hischool/" target="_blank" rel="noreferrer">
            minkou.jp
          </a>
          等）やユーザーからの投稿資料をもとに構造化・集計したものです。
        </p>
        <p>
          校則は年度や学校の判断により随時改定されるため、本サイトの情報が最新または正確であることを保証するものではありません。志望校の選定や最新の校則の確認にあたっては、必ず各学校の公式サイトや生徒手帳等の一次情報をご確認ください。
        </p>
      </section>

      <section className="disclaimer-section">
        <h2>関係機関・外部サービスとの関係</h2>
        <p>
          本サイトは独立した非公式プロジェクトであり、掲載されている各学校・教育委員会・自治体、および参照元の外部サイトとは一切関係ありません。
        </p>
        <p>
          また、本サイトは{" "}
          <a href="https://artificialanalysis.ai/" target="_blank" rel="noreferrer">
            Artificial Analysis
          </a>{" "}
          のパロディとして制作されており、同社および同サービスとは無関係です。
        </p>
      </section>

      <section className="disclaimer-section">
        <h2>損害等の責任について</h2>
        <p>
          本サイトに掲載された情報や機能の利用によって生じたいかなる損害・トラブルについても、運営者は一切の責任を負いかねます。また、本サイトからリンクされた外部サイトの内容・サービスについても責任を負いません。
        </p>
      </section>

      <section className="disclaimer-section">
        <h2>掲載内容の訂正について</h2>
        <p>
          掲載内容に誤りがある場合や、情報の訂正をご希望の場合は、
          <Link href="/submit" prefetch>
            校則投稿フォーム
          </Link>
          から投稿するか、
          <a
            href="https://github.com/nakasyou/highschoolanalysis/issues"
            target="_blank"
            rel="noreferrer"
          >
            GitHub Issues
          </a>{" "}
          よりご連絡ください。
        </p>
      </section>

      <div className="disclaimer-back">
        <Link href="/" prefetch>
          ← 学校一覧へ戻る
        </Link>
      </div>
    </article>
  );
}
