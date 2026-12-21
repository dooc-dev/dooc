class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.53"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.53/dooc-darwin-arm64.tar.gz"
      sha256 "794bf8fe59fb6f420c7536064705bcab388222688e36f09bcce4d068155131eb"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.53/dooc-darwin-x64.tar.gz"
      sha256 "e2a9a176892ca76dc8fc0991ac0c4b00e6ff21b1aea97edbeac962e667c23eda"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.53/dooc-linux-arm64.tar.gz"
      sha256 "ff0f581061ae7280a069498b1fda39324c49873c211762dffd569f558ddb748c"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.53/dooc-linux-x64.tar.gz"
      sha256 "e1f7bd4752e89c8dd4c3f22b1eb032a17d81a3977da13b91c3ff5a738937b39f"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
