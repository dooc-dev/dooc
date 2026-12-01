class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.28"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.28/dooc-darwin-arm64.tar.gz"
      sha256 "7b98fcb5c025a29b84a5e01ec5664ce76d046adba8a20d750720b01d0338e929"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.28/dooc-darwin-x64.tar.gz"
      sha256 "27eb01835c199ca7b179e55812241c210abe2e8182b3ddb202629606384067a4"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.28/dooc-linux-arm64.tar.gz"
      sha256 "a7b3ccfd83c38d5b5ab3384c998f615ca9e2b0640e24e2f7494312b293f04c3a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.28/dooc-linux-x64.tar.gz"
      sha256 "84efa2e7b3ab4013e87af7bd3b421960baa4e023bff2bfb232cb8972fa4f3862"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
