class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.64"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.64/dooc-darwin-arm64.tar.gz"
      sha256 "d94f5e0db2737f2ab913e7f6644481659d49b8bb2489aba333a1e0512d41a75d"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.64/dooc-darwin-x64.tar.gz"
      sha256 "1b1e7d42f028a4f2cd12526bad477328d0a2a6e3a2e5d62ab851a813c64f8e99"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.64/dooc-linux-arm64.tar.gz"
      sha256 "b216149acb577b5f576c8370aa7f5870358c68db01575748e1b33aae56cba7ce"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.64/dooc-linux-x64.tar.gz"
      sha256 "060f8656a6875cbb3c3813cfd5a0952b639943b215457c8c60782af12ded02c6"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
